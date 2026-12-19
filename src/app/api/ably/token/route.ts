import { createTokenHandler } from "../../../../lib/broadcast/token.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const issue = createTokenHandler({
  key: process.env.ABLY_API_KEY,
  code: process.env.TRANSMITTER_ACCESS_CODE,
  vercel: process.env.VERCEL === "1",
});

export function GET(request: Request) {
  return issue(request, "viewer");
}

export function POST(request: Request) {
  return issue(request, "transmitter");
}
