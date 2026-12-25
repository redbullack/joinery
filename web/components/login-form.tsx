"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { preparePassword } from "@/lib/password";

const MESSAGE: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "이메일이나 비밀번호가 맞지 않습니다.",
  USER_ALREADY_EXISTS: "이미 가입한 이메일입니다.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "이미 가입한 이메일입니다.",
  PASSWORD_TOO_SHORT: "비밀번호는 10자 이상이어야 합니다.",
  INVALID_EMAIL: "이메일 형식을 확인해 주세요.",
};

export function LoginForm() {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [name, email, typed] = ["name", "email", "password"].map((key) => String(form.get(key) ?? ""));
    setBusy(true); setError(null);
    const password = await preparePassword(email, typed);
    const { error: failure } = joining ? await authClient.signUp.email({ name, email, password }) : await authClient.signIn.email({ email, password });
    if (failure) {
      setError(MESSAGE[failure.code ?? ""] ?? (failure.status === 429 ? "시도가 너무 많습니다. 잠시 뒤 다시 해 주세요." : "로그인하지 못했습니다. 다시 시도해 주세요."));
      setBusy(false);
      return;
    }
    router.push("/");
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <h1 className="text-3xl font-bold tracking-tight">{joining ? "가입하기" : "로그인"}</h1>
      <p className="text-muted">로그인하면 노드와 결과를 저장하고 공유할 수 있습니다.</p>
      {joining && <Field label="이름" name="name" autoComplete="nickname" maxLength={30} />}
      <Field label="이메일" name="email" type="email" autoComplete="email" />
      <Field label={joining ? "비밀번호 (10자 이상)" : "비밀번호"} name="password" type="password" minLength={joining ? 10 : undefined} autoComplete={joining ? "new-password" : "current-password"} />
      {error && <p role="alert" className="text-sm text-accent">{error}</p>}
      <button className="button button-primary h-11 w-full" disabled={busy}>{busy ? "확인하는 중" : joining ? "가입하기" : "로그인"}</button>
      <button type="button" className="w-full cursor-pointer py-2 text-sm underline underline-offset-4" onClick={() => { setJoining(!joining); setError(null); }}>
        {joining ? "이미 계정이 있습니다" : "처음이라면 가입하기"}
      </button>
    </form>
  );
}

function Field({ label, ...input }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block">{label}</span>
      <input required className="field h-11 text-base" {...input} />
    </label>
  );
}
