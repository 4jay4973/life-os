import { BottomNav } from "@/components/BottomNav";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full max-w-[390px] mx-auto px-5 pt-6 pb-28 flex flex-col gap-6">
      {children}
      <BottomNav />
    </div>
  );
}
