/**
 * Opens the sign-in page at `path` as ChatGPT does, and answers it as the app
 * does when the user clicks Allow. `code` comes from POST /pair.
 */
export async function answerSignIn({ base, path, app, code, origin = app }) {
  const html = await (await fetch(base + path)).text();
  const request = html.match(/#connect=([^"]+)"/)?.[1] ?? "";
  const response = await fetch(base + "/approve", {
    method: "POST",
    headers: { origin },
    body: new URLSearchParams({ request, code }),
  });
  const { redirectTo = null } = response.ok ? await response.json() : {};
  return { status: response.status, redirectTo };
}
