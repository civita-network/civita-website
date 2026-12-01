import { availability, makeHandler } from "@/lib/geometry-submissions/handler.mjs";

export const runtime = "nodejs";
export const maxDuration = 60;

export const GET = availability;
export const POST = makeHandler();
