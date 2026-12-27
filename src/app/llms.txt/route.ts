import { presentation } from "@/lib/seo/llms"

export const dynamic = "force-static"

export function GET() {
  return new Response(presentation(), { headers: { "content-type": "text/plain; charset=utf-8" } })
}
