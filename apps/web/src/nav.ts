import type { Role } from "./api/client";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "管理者",
  teacher: "先生",
  student: "生徒",
};

export interface NavItem {
  to: string;
  label: string;
}

// 役割ごとの画面。中身は、画面ごとの PR で作る
export const NAV: Record<Role, NavItem[]> = {
  student: [
    { to: "/", label: "授業を探す" },
    { to: "/bookings", label: "自分の予約" },
  ],
  teacher: [
    { to: "/", label: "授業枠" },
    { to: "/subjects", label: "担当科目" },
  ],
  admin: [
    { to: "/", label: "授業枠" },
    { to: "/users", label: "ユーザー" },
    { to: "/subjects", label: "科目" },
    { to: "/settings", label: "設定" },
  ],
};
