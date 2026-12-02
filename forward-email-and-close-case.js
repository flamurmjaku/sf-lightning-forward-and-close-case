/** Salesforce Lightning – Forward Email & Close Case (browser console) */
(async function () {
    // Set the Lightning app context, email addresses and Case field values for your org.
    const CONFIG = {
        orgDomain: "<YOUR_ORG_DOMAIN>",
        fwuid: "<YOUR_FWUID>",
        loadedAppHash: "<YOUR_LOADED_APP_HASH>",
        appContextId: "<YOUR_APP_CONTEXT_ID>",
        fromEmail: "<YOUR_VALIDATED_FROM_EMAIL>",
        receiverEmail: "<RECEIVER_EMAIL_ADDRESS>",
        replyPrefixHtml: "Resolved<br /><br /><br />",
        caseFieldsToUpdate: {
            Status: "Closed",
            Reason: "Service"
        }
    };

    const forwardAction = "EmailMessage._Forward";
    const gvpController = "ui.force.components.controllers.recordGlobalValueProvider.RecordGvpController";
    const gvpRoute = "ui-force-components-controllers-recordGlobalValueProvider.RecordGvp";
    const recordController = "aura://RecordUiController";
    const caseIdPattern = /^500[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
    let phase = "preflight";
    let caseId;

    try {
        // 1. Check the org and identify the EmailMessage open in this tab.
        if (location.origin !== `https://${CONFIG.orgDomain}.lightning.force.com`) {
            throw new Error("Check CONFIG.orgDomain against the current Lightning hostname.");
        }
        const emailId = location.pathname.match(
            /^\/lightning\/r\/EmailMessage\/([a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?)\/view\/?$/
        )?.[1];
        if (!emailId) throw new Error("Open the EmailMessage record in Lightning.");

        const cs = window.aura?.clientService || {};
        const token = cs.Ac || cs.Cc || Object.values(cs).find(
            value => typeof value === "string" && value.startsWith("eyJ") && value.length > 50
        );
        if (typeof token !== "string") throw new Error("Aura token unavailable. Reload Lightning.");

        const context = {
            mode: "PROD", fwuid: CONFIG.fwuid, app: "one:one",
            loaded: { "APPLICATION@markup://one:one": CONFIG.loadedAppHash },
            globals: { density: "VIEW_TWO", appContextId: CONFIG.appContextId }, uad: true
        };

        // Send one action and match its reply by ID. An HTTP success alone does not confirm the action.
        async function sendAura(route, pageURI, action) {
            const response = await fetch(`/aura?${route}=1`, {
                method: "POST",
                credentials: "same-origin",
                body: new URLSearchParams({
                    message: JSON.stringify({ actions: [action] }),
                    "aura.context": JSON.stringify(context),
                    "aura.pageURI": pageURI,
                    "aura.token": token
                })
            });
            if (!response.ok) throw new Error(`Salesforce returned HTTP ${response.status}.`);
            const raw = (await response.text()).trim().replace(/^\*\//, "").replace(/\/\*ERROR\*\/$/, "");
            let result;
            try {
                result = JSON.parse(raw);
            } catch {
                throw new Error("Salesforce returned an unreadable response.");
            }
            const reply = result?.actions?.find(item => item?.id === action.id);
            if (reply?.state !== "SUCCESS") {
                throw new Error(reply?.error?.[0]?.message || `No successful response for ${route}.`);
            }
            return { reply, context: result.context };
        }

        // 2. Load the Forward template for the open email to obtain its subject, body and parent.
        const emailPage = `/lightning/r/EmailMessage/${emailId}/view`;
        const templateResult = await sendAura(`r=114&${gvpRoute}.createQuickActionRecords`, emailPage, {
            id: "1;a",
            descriptor: `serviceComponent://${gvpController}/ACTION$createQuickActionRecords`,
            params: { quickActionName: forwardAction, contextIds: [emailId] }
        });
        const provider = templateResult.context?.globalValueProviders?.find(p => p.type === "$Record");
        const templates = provider?.values?.quickActionRecordTemplates?.[forwardAction] || {};
        const entries = Object.values(templates);
        // Use the sole template as a fallback when Salesforce omits the email ID as a key.
        const template = templates[emailId] || (entries.length === 1 && entries[0]);
        if (!template?.fields) throw new Error("Could not identify the forward template for this email.");

        const fields = template.fields;
        caseId = fields.Parent?.value?.id ?? fields.ParentId?.value;
        if (!caseIdPattern.test(caseId)) throw new Error("This email has no identifiable parent Case.");

        // 3. Verify the parent Case and capture its modification time before sending the email.
        const casePage = `/lightning/r/Case/${caseId}/view`;
        const caseResult = await sendAura("r=71&aura.RecordUi.getRecordWithFields", casePage, {
            id: "2;a",
            descriptor: `${recordController}/ACTION$getRecordWithFields`,
            params: { recordId: caseId, fields: ["Case.LastModifiedDate"] }
        });
        const parent = caseResult.reply.returnValue;
        if (parent?.apiName !== "Case" || parent.id?.slice(0, 15) !== caseId.slice(0, 15)) {
            throw new Error("Could not verify the parent Case before forwarding.");
        }
        const lastModified = parent.fields?.LastModifiedDate?.value;
        if (typeof lastModified !== "string" || !Number.isFinite(Date.parse(lastModified))) {
            throw new Error("Could not read LastModifiedDate from the parent Case.");
        }

        // 4. Submit the forward. If the response is lost, Salesforce may already have accepted it.
        phase = "sending";
        await sendAura(`r=114&${gvpRoute}.saveQuickActionRecords`, emailPage, {
            id: "3;a",
            descriptor: `serviceComponent://${gvpController}/ACTION$saveQuickActionRecords`,
            callingDescriptor: "UNKNOWN",
            params: {
                record: {
                    apiName: "EmailMessage", childRelationships: {}, eTag: template.eTag,
                    fields: {
                        HtmlBody: { value: CONFIG.replyPrefixHtml + (fields.HtmlBody?.value || "") },
                        ParentId: { value: caseId },
                        ReplyToEmailMessageId: { value: emailId },
                        Subject: { value: fields.Subject?.value || "" },
                        ToAddress: { value: CONFIG.receiverEmail.trim() },
                        ValidatedFromAddress: { value: CONFIG.fromEmail }
                    }
                },
                quickActionName: forwardAction, contextIds: [emailId], fetchFeedItem: true,
                recordSaveParams: {
                    bypassDedupeCheck: false, triggerAutoResponseEmail: false,
                    triggerOtherEmail: false, triggerUserEmail: false, isAllOrNothing: false,
                    filterInvalidFields: true, useDefaultRule: false, publishEngagementEvent: true,
                    skipCurrencyConversion: true
                }
            }
        });

        // 5. After the forward is accepted, update the Case using its pre-send modification time.
        phase = "closing";
        await sendAura("r=71&aura.RecordUi.updateRecord", casePage, {
            id: "4;a",
            descriptor: `${recordController}/ACTION$updateRecord`,
            params: {
                clientOptions: { ifUnmodifiedSince: lastModified },
                recordId: caseId,
                recordInput: { fields: { ...CONFIG.caseFieldsToUpdate, Id: caseId } }
            }
        });
        alert(`Forward accepted. Case ${caseId} updated successfully.`);
    } catch (error) {
        // Report the last attempted step so a failed Case update does not prompt a duplicate forward.
        const messages = {
            preflight: "Stopped before sending the email.",
            sending: "Forward unconfirmed. Check the Case email history before retrying. No Case update was attempted.",
            closing: `Forward accepted. Update of Case ${caseId} unconfirmed. Refresh the Case and finish the update separately if needed. Do not resend the email.`
        };
        const message = `${messages[phase]}\n\n${error.message}`;
        console.error(message);
        alert(message);
    }
})();
