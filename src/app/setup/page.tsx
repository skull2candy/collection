import Link from "next/link";

export default function SetupPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-xl w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-4">
        <span className="inline-block px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold">
          Supabase Setup Required
        </span>
        <h1 className="text-2xl font-bold text-slate-900">
          Connect Supabase Auth & PostgreSQL
        </h1>
        <p className="text-sm text-slate-600">
          Add your Supabase credentials to <code className="bg-slate-100 px-1.5 py-0.5 rounded">.env.local</code> and run the SQL migrations in <code className="bg-slate-100 px-1.5 py-0.5 rounded">supabase/migrations/</code> to launch the app.
        </p>
        <ol className="list-decimal list-inside text-sm text-slate-700 space-y-2">
          <li>Copy <code>.env.example</code> to <code>.env.local</code> and fill in <code>NEXT_PUBLIC_SUPABASE_URL</code>, <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and <code>SUPABASE_SERVICE_ROLE_KEY</code>.</li>
          <li>Apply migrations <code>0001_initial_schema.sql</code>, <code>0002_rpc_and_rls.sql</code>, and <code>0003_seed_buildings.sql</code> in the Supabase SQL Editor or CLI.</li>
          <li>Create your first Admin user in Supabase Auth and set their <code>profiles.role = &apos;admin&apos;</code>.</li>
          <li>Restart the server and sign in at <Link href="/login" className="text-sky-600 underline font-medium">/login</Link>.</li>
        </ol>
      </div>
    </div>
  );
}
