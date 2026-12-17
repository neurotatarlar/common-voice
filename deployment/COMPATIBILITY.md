# Common Voice frontend compatibility

This deployment uses the upstream React client with Tatar as the recording language. English is available for information pages. The server marks the page with `data-operator` and, when sign-in is unavailable, `data-guest-only`. Upstream builds without these attributes keep the original controls.

| Page or action | Behaviour on this deployment |
| --- | --- |
| Home, About, languages and guidelines | Use the upstream components and local translations. Only scripted speech is collected. Some background information and external references describe Mozilla's original project. |
| Speak and listen | Guest recording, playback, skipping, reporting, voting and contribution counts use the local API. Preview and public statistics are separate. |
| Write | Single sentences include a source. Production submissions await review. Preview text stays in a separate table and never enters the recording pool. |
| Sentence review | Account required. The API returns unvoted items with a null decision. Acceptance requires two independent matching votes. Preview text is never reviewed. |
| Privacy, terms and contact | Local bilingual notice and private request form. Consent is associated with the current guest or account. |
| Profiles, dashboard, goals, challenges and awards | Guest visits return home. The current deployment has no identity provider. Full upstream account features, including avatars, account deletion, takeout and API credentials, are unavailable. |
| Download, partnerships, language requests and demo links | Legacy entry points redirect to About. No Mozilla newsletter, programme registration or dataset catalogue is connected. |
| Spontaneous speech | No contributable locales. Recording links lead to scripted speech. |

## Checks for upstream merges

Run `node deployment/integration.mjs` with the disposable services specified in the Tatar workflow. The tests use a temporary database and S3 emulator. Review changes in the upstream API service, locale routes and navigation.

In a local test instance, visit the home page and the recording, listening, writing, languages, About, guidelines and privacy pages. Check both direct links and navigation. Submit one test sentence, then record five synthetic clips. In a separate browser session play and vote on each clip. The listen page saves votes immediately. Verify that guest controls never prompt for an unavailable login.

Before enabling an identity provider, test login and logout with real provider configuration and audit member-only profile fields, goals, bulk uploads and dashboard actions. Fixture tests of the sentence handlers do not verify identity-provider integration.
