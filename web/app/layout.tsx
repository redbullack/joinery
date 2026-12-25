import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@/app/globals.css";

export const metadata: Metadata = {
  title: { default: "Joinery", template: "%s · Joinery" },
  description: "Link tables to explore data, and see why a query is slow",
};

// 화면을 그리기 전에 테마를 정해 깜빡이지 않게 한다. 고른 적이 없으면 기기 설정을 따른다.
const THEME_SCRIPT = `(() => {
  let theme;
  try { theme = localStorage.getItem("theme"); } catch {}
  if (theme !== "light" && theme !== "dark") theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
