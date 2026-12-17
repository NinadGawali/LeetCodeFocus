# LeetCode Focus

A small Manifest V3 Chrome extension that keeps a problem-solving session focused by blocking selected AI sites and returning you to the LeetCode tab you started from.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select this repository folder.
4. Pin **LeetCode Focus** from Chrome's Extensions menu for convenient access.

To use it in Incognito, open `chrome://extensions`, select **Details** for LeetCode Focus, and enable **Allow in Incognito**. Chrome disables extensions in Incognito by default.

## Use

1. Open a LeetCode problem in the tab you want to keep active.
2. Open the extension popup, choose a duration, and click **Start focus**.
3. The session blocks the configured AI sites, returns tab switches to the problem, and shows a countdown.
4. **Stop** becomes available when the lock expires. The session also ends automatically when its timer finishes.
5. Edit the allowed reference-site domains and default duration from the extension's **Options** page.

The blocked page includes a suggested stuck protocol and a button to return to the locked problem tab.

## Permissions

The extension requests `declarativeNetRequest`, `storage`, `tabs`, and `alarms`. These support AI-site redirects, persistent session/settings/counter data, inspecting and focusing tabs, and ending a session after a browser service-worker suspension. It requests no `host_permissions`: the tab permission is used to inspect tab URLs, and the declarative network rules are restricted to the listed sites.

## Known limits

This extension only applies in the Chrome profile where it is installed. It cannot stop you from using a phone, another browser or profile, or disabling the extension itself. Chrome controls whether extensions run in Incognito, so Incognito access must be enabled explicitly.
