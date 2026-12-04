import { suspendedAccountResponse, websiteAuthenticationSuspended } from "@/lib/website-suspension";
import { unstable_rethrow } from "next/navigation";
import { authConfiguration } from "@/lib/auth/config.mjs";
import { handleAccountPost } from "@/lib/auth/http.mjs";
import { requestDependencies } from "@/lib/auth/server";

export async function POST(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  if (websiteAuthenticationSuspended) return suspendedAccountResponse();
  const config = authConfiguration();
  if (!config) return new Response(null, { status: 404 });
  const { operation } = await params;
  return handleAccountPost(request, operation, {
    siteOrigin: config.siteOrigin,
    resolve: async () => {
      try {
        return await requestDependencies();
      } catch (error) {
        unstable_rethrow(error);
        throw error;
      }
    },
    log: (message: string, detail: string) => console.error(`[civita-auth] ${message}`, detail),
  });
}
