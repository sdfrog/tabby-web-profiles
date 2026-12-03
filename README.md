# tabby-web-profiles

> **Note:** This plugin was written entirely by AI — code, tests, and
> documentation. Review it before relying on it in production.

A [Tabby](https://tabby.sh) plugin that turns a web page into a connection
profile. It opens the site in its own tab and optionally fills the login form
with saved credentials.

![Adding a web profile and autofilling the login form](web-profile-demo.gif)

## Requirements

* Tabby 1.0.200+ (tested on `1.0.231-nightly`).
* Node.js 18+ and npm for manual installation.

## Installation

```sh
cd "$APPDATA/tabby/plugins"        # Windows
# cd ~/.config/tabby/plugins      # Linux
npm install tabby-web-profiles
```

Or from [Releases](https://github.com/sdfrog/tabby-web-profiles/releases):

```sh
npm install ./tabby-web-profiles-1.0.0.tgz
```

Restart Tabby.

## Usage

1. **Settings → Profiles → New profile → Web page**.
2. Enter the URL and, optionally, a username and password.
3. Start the profile.

Right-click an open tab → **Save page as web profile…** to save it as a profile.

`Ctrl+F` (`Cmd+F` on macOS) opens in-page search.

## Features

* Address bar and navigation buttons.
* Login form autofill on load, navigation, and in SPAs, including same-site
  iframes.
* Optional automatic form submission.
* Password storage in the Tabby Vault or in `config.yaml`.
* Profile name as the tab title.
* Per-profile TLS certificate override.
* Tab recovery after a Tabby restart.

## Passwords

With the Vault enabled, the password is stored as a `web:password` secret
keyed by `{ origin, username }`. Autofill only works within the profile's site:
protocol and port must match, subdomains are allowed. Without the Vault, the
password is stored in `config.yaml` in plain text.

## Limitations

* Does not bypass CAPTCHA or 2FA.
* In-page search does not look inside iframes.

## License

MIT. See [`LICENSE`](LICENSE).
