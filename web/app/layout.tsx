import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

// 모든 화면이 로그인 상태와 DB를 읽는다. 빌드할 때 미리 그리지 않는다.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Joinery", template: "%s · Joinery" },
  description: "테이블을 선으로 이어 데이터를 조회하고, 느린 이유까지 확인하는 도구",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
