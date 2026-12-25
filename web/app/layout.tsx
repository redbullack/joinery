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

// 브라우저의 자동 번역은 React가 그린 글자를 다른 태그로 바꿔치기해, 다음에 화면을 고칠 때 오류로 멈추게 한다. 그래서 끈다(translate="no").
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" translate="no" className="h-full antialiased" suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
