import path from "path";
const bp = process.env.ARENA_BASE_PATH || "";
export default {
  output: "export", trailingSlash: true, images: { unoptimized: true }, basePath: bp, assetPrefix: bp || undefined, env: { NEXT_PUBLIC_BASE: bp },
  webpack(config) { config.module.rules.push({ test: /\.jsx?$/, include: ["lib", "screens", "components", "app"].map(d => path.resolve(d)), enforce: "pre", use: path.resolve("lib/cur-loader.cjs") }); return config; },
};
