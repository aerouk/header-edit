# Header Edit

A Chrome extension for adding or replacing outgoing request headers. Rules are stored in your Chrome profile.

## Install

1. Download and extract the ZIP from the [latest release](https://github.com/aerouk/header-edit/releases/latest), or use a local checkout.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Select **Load unpacked** and choose the folder containing `manifest.json`.
4. Open **Header Edit** from Chrome’s Extensions menu. Pin it for quicker access.

## Set an override

Choose **New rule**, enter a header name and value, and choose where it applies. Open a saved rule and use the switch beside **Edit rule** to turn it off or on immediately. The switch keeps the rule’s request types and destination settings.

| Setting | Behaviour |
| --- | --- |
| **All requests** | Applies to every supported request type within the chosen destination. |
| **Selected request types** | Applies to the checked types, such as page navigations or Fetch / XHR. |
| **Any host** | Matches any destination Chrome allows the extension to modify. |
| **Exact host** | Matches a single hostname at any port. For example, `api.example.com` matches that host and its ports. |
| **Wildcard** | `*.example.com` matches subdomains at any depth. `api-*.example.com` matches within one label. |
| **Hostname regex** | `^(api\|staging)\.example\.com$` matches either hostname. The pattern matches the entire hostname, case-insensitively, within the site domains you enter. |

Use the switch at the top to pause or resume all rules. If multiple rules set the same header on the same request, the last matching rule in the list takes precedence within the extension.

Chrome’s site access setting controls where the extension can change headers. The rules apply to requests that reach Chrome’s network stack. [Chrome’s network rules reference](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest/)

## Site access and privacy

Chrome asks for site access when you save or enable a rule that needs it. Exact-host rules request their destination. Wildcard rules with a fixed domain request that domain and its subdomains. For a hostname regex or a wildcard with no fixed domain, enter the site domains the rule may cover. Choose **Any host** to request access across web destinations. For cross-origin requests, you can also grant access to the sites that initiate them.

Rules that use recognised credential headers or values you mark **Sensitive value** apply only to HTTPS requests to one exact hostname. When upgrading from 1.0.0, edit and re-enable any regex, unbounded wildcard, or sensitive rule that needs a narrower destination.

Header Edit stores rule settings locally in Chrome. Matching destinations receive the header values you configure. [Privacy policy](PRIVACY.md)

## Chrome Web Store

Upload the ZIP from the [latest release](https://github.com/aerouk/header-edit/releases/latest) to the Chrome Web Store Developer Dashboard. For link-only distribution, choose **Unlisted**. The store signs the package for installation in Chrome. [Chrome Web Store publishing guide](https://developer.chrome.com/docs/webstore/publish)
