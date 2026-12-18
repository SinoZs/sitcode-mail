import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "sitcode-mail-webmail",
    timestamp: new Date().toISOString(),
  });
}
