import { contentType } from "@std/media-types";
import { extname, join, normalize } from "@std/path";

const readFile = async (path: string): Promise<Uint8Array<ArrayBuffer> | null> => {
  try {
    const stat = await Deno.stat(path);
    if (!stat.isFile) return null;
    return await Deno.readFile(path);
  } catch {
    return null;
  }
};

const typeFor = (path: string): string =>
  contentType(extname(path)) ?? "application/octet-stream";

const safeJoin = (root: string, pathname: string): string => {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.(\/|\\|$))+/, "");
  return join(root, rel);
};

export const serveStatic = async (webDir: string, pathname: string): Promise<Response> => {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = safeJoin(webDir, requested);

  const file = await readFile(filePath);
  if (file !== null) {
    return new Response(file, { headers: { "content-type": typeFor(filePath) } });
  }

  const indexPath = join(webDir, "index.html");
  const index = await readFile(indexPath);
  if (index !== null) {
    return new Response(index, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  return new Response("SPA not built. Run `deno task build`.", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
};
