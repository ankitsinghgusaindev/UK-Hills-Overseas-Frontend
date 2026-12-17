import { env } from "../config/env";

export class ApiError extends Error {
  constructor(
    message,
    {
      status = null,
      requestId = null,
      code = null,
      method = null,
      path = null,
    } = {},
  ) {
    super(message);

    this.name = "ApiError";
    this.status = status;
    this.requestId = requestId;
    this.code = code;
    this.method = method;
    this.path = path;
  }
}

/**
 * Logs safe diagnostic details for an API error.
 * Never log request bodies, passwords, tokens, or payment details.
 */
function logApiError(error) {
  console.error("[API Error]", {
    message: error.message,
    status: error.status,
    code: error.code,
    requestId: error.requestId,
    method: error.method,
    path: error.path,
  });
}

export async function apiRequest(path, options = {}) {
  const {
    method = "GET",
    headers = {},
    body,
    timeout = 15000,
    signal: externalSignal,
    ...otherOptions
  } = options;

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  const url = `${env.API_URL}${normalizedPath}`;

  const requestHeaders = new Headers(headers);

  let requestBody = body;

  // Automatically serialize JavaScript objects.
  if (
    body !== undefined &&
    body !== null &&
    typeof body === "object" &&
    !(typeof FormData !== "undefined" && body instanceof FormData)
  ) {
    requestHeaders.set("Content-Type", "application/json");
    requestBody = JSON.stringify(body);
  }

  const controller = new AbortController();

  let timedOut = false;

  // Forward cancellation from the caller.
  const handleExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  } else {
    externalSignal?.addEventListener("abort", handleExternalAbort, {
      once: true,
    });
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);

  try {
    const response = await fetch(url, {
      ...otherOptions,
      method,
      headers: requestHeaders,
      body: requestBody,
      credentials: "include",
      signal: controller.signal,
    });

   
const requestId = response.headers.get("X-Request-ID");

const responseText = await response.text();

let result = null;
let invalidJson = false;

// Try to parse the response body.
if (responseText) {
  try {
    result = JSON.parse(responseText);
  } catch {
    invalidJson = true;
  }
}

// First check the HTTP status.
// Even if the response body is not valid JSON,
// an unsuccessful HTTP response is still an HTTP error.
if (!response.ok) {
  throw new ApiError(
    result?.message || `Request failed with status ${response.status}`,
    {
      status: response.status,
      requestId,
      code: "HTTP_ERROR",
      method,
      path: normalizedPath,
    }
  );
}

// If HTTP succeeded but the response contains invalid JSON,
// classify it as an invalid response.
if (invalidJson) {
  throw new ApiError("Server returned an invalid response.", {
    status: response.status,
    requestId,
    code: "INVALID_RESPONSE",
    method,
    path: normalizedPath,
  });
}

// Handle application-level errors.
if (result?.success === false) {
  throw new ApiError(
    result?.message || "The request could not be completed.",
    {
      status: response.status,
      requestId,
      code: "HTTP_ERROR",
      method,
      path: normalizedPath,
    }
  );
}


    return result;
  } catch (error) {
    if (error instanceof ApiError) {
      logApiError(error);
      throw error;
    }

    let apiError;

    if (timedOut) {
      apiError = new ApiError("Request timed out. Please try again.", {
        code: "TIMEOUT",
        method,
        path: normalizedPath,
      });
    } else if (externalSignal?.aborted) {
      apiError = new ApiError("Request was cancelled.", {
        code: "REQUEST_CANCELLED",
        method,
        path: normalizedPath,
      });
    } else {
      apiError = new ApiError(
        "Unable to connect to the server. Please check your connection and try again.",
        {
          code: "NETWORK_ERROR",
          method,
          path: normalizedPath,
        },
      );
    }

    logApiError(apiError);
    throw apiError;
  } finally {
    clearTimeout(timeoutId);

    externalSignal?.removeEventListener("abort", handleExternalAbort);
  }
}
