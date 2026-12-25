export { default, metadata } from "@/components/root-layout";

// 모든 화면이 로그인 상태와 DB를 읽는다. 빌드할 때 미리 그리지 않는다.
export const dynamic = "force-dynamic";
