# Sanitisation checklist

Run this checklist on every file before anything from this playbook is shared outside the private repository. Tick every item. If one fails, fix it and run the whole list again.

## Checklist

- [ ] No content files. The product's own content, such as prompts, answers, drafts, assets and staging data, is not included.
- [ ] No secrets. There are no keys, tokens, passwords, certificates or connection strings, and none appear in earlier versions of the files either. Run the secret scan over the full history of what you publish.
- [ ] No personal data. There are no names, email addresses, usernames, handles, phone numbers, home paths or machine names of any person.
- [ ] No employer data. There are no employer names, internal hostnames, internal tools, internal documents, internal ticket references or anything covered by an employment agreement.
- [ ] No private repository URLs. Remove or replace links to private repositories, private hosting projects and private dashboards.
- [ ] No session identifiers. There are no agent session ids, conversation ids, transcript paths or request ids.
- [ ] Configuration examples use placeholders for every value that identifies an account, project or machine.
- [ ] Every link in the published files resolves, and none points to a private location.
- [ ] A second person, or a fresh agent session, has read the final files with this list.

## After the check

Record the date of the check and the result in the [failure log](failure-log.md) if anything was found. Fixing a leak after publication is much harder than stopping it here.
