# Salesforce Lightning – Forward Email & Close Case

Forward the email you have open in Salesforce Lightning, then close its parent Case with the field values your team uses for resolution. This browser console script works on one EmailMessage at a time.

## How It Works

1. Reads the EmailMessage ID from the current record URL and requests the Lightning **Forward** quick-action template.
2. Verifies the parent Case and reads its `LastModifiedDate`. If either check fails, the workflow stops before sending.
3. Prepends your resolution note to the template body and forwards the email to `receiverEmail` using the configured sender and template subject.
4. After Salesforce accepts the forward, updates the Case using `caseFieldsToUpdate` and the saved timestamp. If the Case has changed in the meantime, the update can report a conflict.

---

## Setup & Configuration

Start with a sandbox Case, an email attached to that Case and a recipient whose inbox you can check. Your Salesforce user needs permission to forward the email, use the selected sender address, read the parent Case and its last-modified timestamp, and update the configured Case fields.

### Step 1 · Set the Lightning context

Open an EmailMessage in the Lightning app where you will run the script. In browser DevTools, open **Network**, open the **Forward** composer and inspect the request payload for the forward template. Copy the following values into the `CONFIG` block in your local copy of [forward-email-and-close-case.js](./forward-email-and-close-case.js).

| Setting | Where to find it |
| --- | --- |
| `orgDomain` | The portion of the current Lightning hostname before `.lightning.force.com`, e.g. `my-company--dev.sandbox`. |
| `fwuid` | `aura.context → fwuid` |
| `loadedAppHash` | `aura.context → loaded → APPLICATION@markup://one:one` |
| `appContextId` | `aura.context → globals → appContextId` |

The script reads the Aura token from the current browser session. Keep live session data, customer emails and request captures out of the repository.

### Step 2 · Choose the sender and recipient

| Setting | Example | Purpose |
| --- | --- | --- |
| `fromEmail` | `support@example.com` | A sender address available to your user in the Forward composer. |
| `receiverEmail` | `archive@example.com` | The destination address used for every run of this configuration. |
| `replyPrefixHtml` | `"Resolved<br /><br />"` | HTML inserted above the forwarded message. |

### Step 3 · Choose the Case fields

Use field API names and values accepted by the Case record type and support process. For example, if your org uses the closed status `Closed` and the reason `Service`:

```javascript
caseFieldsToUpdate: {
    Status: "Closed",
    Reason: "Service"
}
```

Include any resolution fields required by your validation rules. To close the Case, choose a status your org classifies as closed. The success alert confirms that Salesforce accepted the update.

---

## Usage

1. Open the **EmailMessage record** at `/lightning/r/EmailMessage/<id>/view`.
2. Check the configured recipient and sender before running. The script sends immediately, without a preview or confirmation.
3. Run the configured script once in **DevTools → Console**, or save it as a DevTools Snippet for reuse.
4. Refresh the Case and check its status and email history. On your first sandbox run, also check the recipient inbox for the expected subject, formatting and any required attachments. The script does not explicitly copy attachments.

## If Something Fails

| What you see | What to check |
| --- | --- |
| Open the EmailMessage record in Lightning | Open the email's own record page. A Case page or an open composer has a different URL. |
| Aura token or forward template unavailable | Reload Lightning, check that Forward is available for this record and verify the context values against the current app. |
| Forward accepted, Case update unconfirmed | Refresh the Case first. If it still needs closing, review any intervening edits and required fields, then finish the update separately. Running the full script again can send another copy. |
| Connection interrupted during send | Check the Case email history and the recipient inbox before retrying. An interrupted response leaves the send outcome uncertain. |

## Disclaimer

This script relies on internal Lightning Aura endpoints and response formats that may change with Salesforce releases. The forward and the Case update are separate requests. A failed Case update cannot recall an email already sent.
