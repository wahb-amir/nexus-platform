import { getIntegrationApp } from "../setup/integration.setup.js";

let nextTestIp = 2;

function getNextTestIp(): string {
  if (nextTestIp > 0xffffff) {
    throw new Error("Exhausted generated test IP addresses.");
  }

  const secondOctet = (nextTestIp >>> 16) & 255;
  const thirdOctet = (nextTestIp >>> 8) & 255;
  const fourthOctet = nextTestIp & 255;
  const address = `127.${secondOctet}.${thirdOctet}.${fourthOctet}`;
  nextTestIp += 1;
  return address;
}

export function makeRequest(
  endpoint: string,
  method:
    | "GET"
    | "POST"
    | "PUT"
    | "DELETE"
    | "PATCH"
    | "OPTIONS"
    | "HEAD"
    | "QUERY",
  payload?: Record<string, unknown>,
  options?: { headers?: Record<string, string> },
) {
  return getIntegrationApp().inject({
    method,
    url: endpoint,
    payload,
    ...options,
    remoteAddress: getNextTestIp(),
  });
}
