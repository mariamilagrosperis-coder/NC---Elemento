import { AuthCard } from "@/components/auth-card";
import { ResetForm } from "@/components/auth-forms";
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <AuthCard title="Definir nueva contraseña">{token ? <ResetForm token={token} /> : <p className="text-sm text-red-700">Enlace inválido.</p>}</AuthCard>;
}
