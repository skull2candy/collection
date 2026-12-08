import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Building Billing & Collections",
    short_name: "Building Billing",
    description:
      "Multi-building electricity metering, maintenance billing, collections, and INR reports across RYHAN SQUARE, LONDON HOUSE 3 & KAILASHA.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f6f8fa",
    theme_color: "#0f766e",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
