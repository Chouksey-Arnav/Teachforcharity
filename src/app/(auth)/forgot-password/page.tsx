import { connection } from "next/server";
import { makePageToken } from "@/lib/auth/form-guard";
import { ForgotPasswordForm } from "./form";

export default async function ForgotPasswordPage() {
  await connection(); // made for each visit: the form's token says when
  return <ForgotPasswordForm token={makePageToken()} />;
}
