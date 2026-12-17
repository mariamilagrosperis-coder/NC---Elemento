import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { LoginForm } from "@/components/auth-forms";
import { getCurrentUser } from "@/server/auth/session";

export default async function Page() {
  if (await getCurrentUser()) redirect("/");
  return <AuthCard title="Iniciar sesión"><LoginForm demo={process.env.APP_ENV !== "production" && process.env.SEED_DEMO_DATA === "true"} /></AuthCard>;
}
