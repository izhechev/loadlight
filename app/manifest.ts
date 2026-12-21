import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "LoadLight",
    short_name: "LoadLight",
    description: "Plan your tasks and check your weekly workload.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#e7f6ff",
    theme_color: "#0a3a4a",
    icons: [192, 512].map(size => ({
      src: `/icons/loadlight-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
