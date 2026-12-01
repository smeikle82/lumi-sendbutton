# Lumi Send-Button

A standalone [Lumiverse](https://github.com/prolix-oc/Lumiverse) Spindle extension for sending a user message without triggering AI generation.

**Current version:** 0.1.1 · **Author:** Thanatos

## Features

- Dedicated outlined paper-plane button immediately to the left of the native Send button.
- **Send Without Generation** action in the composer Extras menu as a fallback.
- Both buttons share the same submission handler and duplicate-submission protection.
- The draft is cleared only after the server confirms the save.
- No LLM calls, generation interceptors, or Council integration.
- No generation permission required.

## Installation

1. Open Lumiverse's Extensions panel and install from this repository URL:

   `https://github.com/smeikle82/lumi-sendbutton`

2. Enable the extension and approve the requested `chat_mutation`, `chats` and `personas` permissions.
3. Open a saved chat and type a plain-text message.
4. Click the dedicated button next to normal Send, or choose **Send Without Generation** in the composer Extras menu.

Normal Send remains unchanged. If a Lumiverse UI update prevents the dedicated button from appearing, use the Extras menu.

## Testing

Run the mock tests from the repository root with a current Node.js version:

```sh
node tests/smoke.cjs
node tests/inline.cjs
```

For live acceptance testing, use a disposable chat:

- Both entry points save a user message once without triggering Council deliberations or AI generation.
- The composer clears after confirmed success, and a changed draft is preserved.
- Switching chats, starting/stopping generation and remounting the composer does not duplicate the inline button.
- Disabling the extension removes both entry points.
- Confirm the saved message persists after refreshing and is included in the next normal generation. Check native empty-composer Send behavior on your installed host.
- Switch personas and check the displayed speaker name.

## Scope and limitations

Text-only saved single-player chats, while idle. This bypasses the native composer send path: attachments, group-chat mention routing, multiplayer turn rules, native persona metadata and message-content processors (e.g. timestamp extensions) are not guaranteed to be preserved. Do not use the special action with attachments or in multiplayer/group chats. The public composer state does not expose pending attachments, so the extension cannot detect them. The append API supports an optional saved name, not full native persona metadata.

Generation event guards are best-effort (they observe events after loading); do not use during a running generation. The extension cannot prevent concurrent use of native Send in another tab. Server responses are addressed to the originating authenticated user (and frontend session where supported). Chat ownership is checked with `userId` before the chat-ID-addressed append. No automatic retries: inspect the chat before retrying an unconfirmed save.

The inline button uses Spindle's DOM helper with a scoped layout lookup. It reconciles composer remounts every 750 ms and falls back to the Extras menu if no unique anchor is found. Version 0.1.0's backend is unchanged in 0.1.1; the new inline placement has passed mock tests but still requires live verification.

## Development

The prebuilt `dist/` files are intentionally tracked because Spindle loads them directly. No build step or npm dependencies are required.

## Acknowledgements

Built for Lumiverse and its Spindle extension API. This is an independent community extension, not an official Lumiverse component.

- [Lumiverse source](https://github.com/prolix-oc/Lumiverse)
- [Composer API](https://docs.lumiverse.chat/frontend-api/composer/)
- [UI placement](https://docs.lumiverse.chat/frontend-api/ui-placement/)
- [Chat Mutation API](https://docs.lumiverse.chat/backend-api/chat-mutation/)
- [Frontend communication](https://docs.lumiverse.chat/backend-api/frontend-communication/)

## License

[MIT](LICENSE).
