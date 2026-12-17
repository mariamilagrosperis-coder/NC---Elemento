import Link from "next/link";
import { AuthCard } from "@/components/auth-card";
export default function Page() {
  return <AuthCard title="Sin permisos"><p className="mb-4 text-sm text-gray-600">Su perfil no tiene acceso a este módulo. Si lo necesita, solicítelo al administrador del sistema.</p><Link href="/" className="btn-primary w-full">Volver al inicio</Link></AuthCard>;
}
