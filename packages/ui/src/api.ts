export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public body: Record<string, any> = {},
  ) {
    super(code);
  }
}

const csrf = () =>
  document.cookie
    .split("; ")
    .find((c) => c.startsWith("tr_csrf="))
    ?.split("=")[1] ?? "";

function send(method: string, path: string, body?: unknown) {
  return fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-csrf-token": csrf() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= send("POST", "/auth/refresh")
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Calls the API. Renews the 15 minute access cookie once if it has run out. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await send(method, path, body);
  if (res.status === 401 && !path.startsWith("/auth/") && (await refresh())) {
    res = await send(method, path, body);
  }
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError((json.error ?? "server_error").split(":")[0]!, res.status, json as Record<string, any>);
  return json as T;
}

/** Messages for the short error codes the server sends. */
export const ERROR_TEXT: Record<string, string> = {
  invalid_login: "Mobile number or password is not correct.",
  totp_required: "Enter the 6-digit code from your authenticator app.",
  locked: "Too many wrong tries. Try again in 15 minutes.",
  too_many_requests: "Too many requests. Wait a minute and try again.",
  account_disabled: "This login has been switched off. Contact the owner.",
  shop_blocked: "This shop is blocked. Contact the owner.",
  device_limit: "This login is already on the most devices allowed. Log out on another device first.",
  link_invalid: "This link has already been used or has expired. Ask for a new one.",
  not_logged_in: "Please log in again.",
  forbidden: "You do not have access to this.",
  view_only: "This shop is in view only mode. A payment is needed to make changes.",
  mobile_in_use: "This mobile number already has a login.",
  user_limit_reached: "All shop users allowed have been used. Raise the limit first.",
  below_current_users: "This shop already has more shop users than that. Remove some first.",
  plan_in_use: "Some shops use this plan. Move them to another plan first.",
  confirm_mismatch: "The Shop ID does not match.",
  future_date: "The date can’t be in the future.",
  invalid_input: "Please check what you entered.",
  not_found: "Not found. It may have been removed.",
  duplicate_mobile: "A customer with this mobile number already exists.",
  duplicate_id: "A customer with this ID number already exists.",
  duplicate_customer: "This customer was just saved by someone else. Search for them.",
  code_in_use: "This unit code is already used.",
  unit_in_use: "Some units are on rent or held. Take them back first.",
  photo_too_large: "The photo is too big. Take it again.",
  photo_not_jpeg: "The photo must be a JPG image.",
  csrf_failed: "Please refresh the page and try again.",
  server_error: "Something went wrong. Try again.",
};
export const errText = (e: unknown) =>
  e instanceof ApiError ? (ERROR_TEXT[e.code] ?? ERROR_TEXT.server_error!) : "Could not reach the server. Check the internet and try again.";

/** Sends a JPEG photo as the raw request body. */
export async function uploadPhoto(path: string, photo: Blob): Promise<void> {
  const go = () =>
    fetch(path, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": "image/jpeg", "x-csrf-token": csrf() },
      body: photo,
    });
  let res = await go();
  if (res.status === 401 && (await refresh())) res = await go();
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError((json.error ?? "server_error").split(":")[0]!, res.status);
  }
}

/** Error text, with the unit code or other detail the server added after a colon. */
export const errDetail = (e: unknown) => (e instanceof ApiError && typeof e.body.error === "string" ? e.body.error.split(":")[1] : undefined);
