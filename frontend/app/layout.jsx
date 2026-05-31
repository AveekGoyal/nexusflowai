import "./globals.css";
import "@xyflow/react/dist/style.css";

export const metadata = {
  title: "NexusFlow AI",
  description: "AI agent orchestration platform",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
