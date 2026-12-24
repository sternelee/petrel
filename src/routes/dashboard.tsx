import { Hono } from "hono";
import cssText from "../ui/app.css?inline";
import { BRAND_CLIENT_JS } from "../ui/brand-client";
import editorJs from "../ui/provider-editor.js?raw";
import usageJs from "../ui/usage-view.js?raw";
import oauthJs from "../ui/oauth-view.js?raw";
import clientJs from "../ui/client.js?raw";
import { AdminDocument } from "../ui/layout";

export const dashboardHtmlRoutes = new Hono<{ Bindings: Env }>();

dashboardHtmlRoutes.get("/", (c) => {
  return c.html(<AdminDocument cssText={cssText} clientJs={BRAND_CLIENT_JS + ";\n" + editorJs + ";\n" + usageJs + ";\n" + oauthJs + ";\n" + clientJs} />);
});

export default dashboardHtmlRoutes;
