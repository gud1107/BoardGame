import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site/siteUrl";

/** Keep admin/account/API routes out of search; everything else is public (2026-12-25). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/account", "/auth", "/login", "/signup", "/visitors", "/doodle-lab"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
