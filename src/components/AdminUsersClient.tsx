"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HardDrive, ShieldCheck, UserCheck, UserPlus, Users } from "lucide-react";
import {
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import type { Profile, UserRole } from "@/types/domain";

export function AdminUsersClient({ initialUsers }: { initialUsers: Profile[] }) {
  const router = useRouter();
  const [users, setUsers] = useState(initialUsers);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<UserRole>("collector");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleRoleChange(userId: string, nextRole: UserRole) {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, role: nextRole }),
    });
    if (res.ok) {
      setUsers(users.map((u) => (u.id === userId ? { ...u, role: nextRole } : u)));
      router.refresh();
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, fullName, role }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Failed to create staff user");
      return;
    }
    setEmail("");
    setPassword("");
    setFullName("");
    const refreshed = await fetch("/api/admin/users").then((r) => r.json());
    if (refreshed.users) setUsers(refreshed.users);
  }

  const activeCount = users.filter((u) => u.is_active).length;
  const adminCount = users.filter((u) => u.role === "admin").length;
  const staffCount = users.length - adminCount;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin • Access Control"
        title="Staff Users & Role Permissions"
        description="Provision team credentials and manage Admin, Billing Staff, and Collector workspace access."
        actions={
          <Link
            href="/admin/storage"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
          >
            <HardDrive className="w-3.5 h-3.5 text-teal-700" />
            Space Management →
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total Staff Accounts"
          value={users.length}
          hint={`${activeCount} currently active`}
          icon={<Users className="w-4.5 h-4.5" />}
          tone="teal"
        />
        <StatCard
          label="Admin Controllers"
          value={adminCount}
          hint="Full system & storage access"
          icon={<ShieldCheck className="w-4.5 h-4.5" />}
          tone="indigo"
        />
        <StatCard
          label="Billing & Collectors"
          value={staffCount}
          hint="Operational billing & collection staff"
          icon={<UserCheck className="w-4.5 h-4.5" />}
          tone="emerald"
        />
      </div>

      <SectionCard
        title="Provision New Staff Account"
        subtitle="Creates Supabase Auth login and assigns operational permissions immediately"
      >
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full Name"
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (8+ chars)"
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
          >
            <option value="collector">Collector</option>
            <option value="billing_staff">Billing Staff</option>
            <option value="admin">Admin</option>
          </select>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            {saving ? "Adding..." : "Add Staff"}
          </button>
        </form>
      </SectionCard>

      <SectionCard
        title="Staff Directory"
        subtitle="Update roles live — changes take effect on the user's next request"
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Staff Member</th>
                <th className="px-5 py-3">Email</th>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="px-5 py-3.5 font-semibold text-slate-900">
                    {u.full_name}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">{u.email}</td>
                  <td className="px-5 py-3.5">
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="admin">Admin</option>
                      <option value="billing_staff">Billing Staff</option>
                      <option value="collector">Collector</option>
                    </select>
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge
                      label={u.is_active ? "Active" : "Disabled"}
                      tone={u.is_active ? "emerald" : "slate"}
                      dot={u.is_active}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
