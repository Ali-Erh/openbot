# Desktop app without OpenBot servers

The desktop app in this copy does not connect to `openbot.run`, `openbot.site` or a subdomain of them.

## What changed

| Connection | Change |
| --- | --- |
| Usage data and error reports (`analytics.openbot.run`) | Off in all builds. There is no setting to turn them on. |
| Account service (`api.openbot.run`) | No default address. The app opens with a local account that stays on this computer, so there is no sign-in. |
| Remote access (`signal.openbot.run`) | Not reachable, because the account service gives its address. |
| App updates and the minimum version check | Off. Packages have no update address. |
| Provider version and block lists in the original GitHub repository | The app uses the copies in this repository. |
| All other requests to these domains | `src/main/openbot-service-block.ts` stops them. |

The block covers the browser engine, Node lookups, `fetch` and links that open in another browser. It also
applies to pages that an agent opens in the built-in browser.

## What does not work

- OpenBot sign-in, and all that needs it: phone and web access, joined servers, hosted servers, credits
  and plans, published pages, webhooks and the community marketplace.
- Plugins that OpenBot hosts, such as Outlook mail and calendar, and MCP sign-ins that need an
  `openbot.run` return page.
- A profile picture. The name and chat color work.
- Links to the OpenBot website.
- Automatic updates. To update, merge the original repository and build the app again.

## What still uses the network

- The AI providers that you connect, such as Anthropic and OpenAI. They get your prompts and the files that
  an agent reads.
- Downloads of provider tools and their latest version numbers, from GitHub, npm and the providers.
- Pages, plugins and connectors that you or an agent use.
- Commands that an agent runs in a terminal. They are separate programs, and this block does not apply to them.

Your own account service still works: set `OPENBOT_AUTH_API_URL`. See [self-hosting](self-hosting.md).
