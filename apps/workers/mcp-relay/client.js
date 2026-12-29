/** ChatGPT's public description of itself, which is also its client ID. */
export const CHATGPT_CLIENT = "https://chatgpt.com/oauth/client.json";

const decode = (text) => {
  try {
    return atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return "";
  }
};
function issuerOf(assertion) {
  try {
    return JSON.parse(decode(assertion.split(".")[1])).iss;
  } catch {
    return null;
  }
}
function basicUser(header) {
  const encoded = /^basic\s+(\S+)/i.exec(header ?? "")?.[1];
  const user = encoded ? decode(encoded).split(":")[0] : "";
  try {
    return decodeURIComponent(user.replace(/\+/g, " "));
  } catch {
    return user;
  }
}
/** Parsed as the library does: it accepts a tab in `ht\ttps:`, for example. */
function isAddress(id) {
  try {
    return /^https?:$/.test(new URL(id).protocol);
  } catch {
    return false;
  }
}

/** The fields of a token request, leaving the request readable. */
export const tokenForm = (r) =>
  r
    .clone()
    .formData()
    .catch(() => null);

/**
 * Whether a request names a client by an address other than ChatGPT's. The
 * OAuth library fetches any address it is given, so this must run before it.
 */
export async function isForeignClient(r) {
  const { pathname, searchParams } = new URL(r.url);
  if (pathname !== "/authorize" && pathname !== "/token") return false;
  const form = r.method === "POST" ? await tokenForm(r) : null;
  const named = [
    ...searchParams.getAll("client_id"),
    ...(form?.getAll("client_id") ?? []),
    ...(form?.getAll("client_assertion") ?? []).map(issuerOf),
    basicUser(r.headers.get("Authorization")),
  ];
  return named.some((id) => isAddress(id) && id !== CHATGPT_CLIENT);
}
