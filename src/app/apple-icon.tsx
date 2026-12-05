import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #0F172A 0%, #0F3A4A 55%, #0F766E 100%)",
          borderRadius: 40,
          position: "relative",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
            width: 82,
            height: 112,
            background: "#FFFFFF",
            borderRadius: 12,
            padding: 14,
            marginRight: 18,
          }}
        >
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              style={{
                display: "flex",
                width: "100%",
                justifyContent: "space-between",
              }}
            >
              <div style={{ width: 20, height: 15, borderRadius: 3, background: "#0F766E" }} />
              <div style={{ width: 20, height: 15, borderRadius: 3, background: "#14B8A6" }} />
            </div>
          ))}
          <div style={{ width: 22, height: 22, borderRadius: 4, background: "#0F172A" }} />
        </div>

        <div
          style={{
            position: "absolute",
            right: 22,
            bottom: 22,
            width: 64,
            height: 64,
            borderRadius: 999,
            background: "#10B981",
            border: "6px solid #0F172A",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#FFFFFF",
            fontSize: 34,
            fontWeight: 800,
          }}
        >
          ₹
        </div>
      </div>
    ),
    { ...size }
  );
}
