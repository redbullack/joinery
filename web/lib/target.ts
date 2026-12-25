/** Cloudflare에 올리는 공개 버전인지. 빌드할 때 정해진다. */
export const CLOUDFLARE = process.env.NEXT_PUBLIC_TARGET === "cloudflare";

/** 공개 버전의 화면은 미리 만든 파일이라 주소마다 파일을 둘 수 없다. 번호를 물음표 뒤에 붙인다. */
export const savedHref = (id: string) => (CLOUDFLARE ? `/q?id=${id}` : `/q/${id}`);
