export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-white via-gray-50 to-brand-50 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <img src="/logo.svg" alt="ELEMENTO" className="mx-auto h-10" />
          <p className="mt-2 text-sm text-gray-500">Gestión de Notas de Crédito</p>
        </div>
        <div className="card p-6"><h1 className="mb-4 text-lg font-semibold">{title}</h1>{children}</div>
        <p className="mt-4 text-center text-xs text-gray-400">Acceso exclusivo para personal autorizado de Elemento.</p>
      </div>
    </div>
  );
}
