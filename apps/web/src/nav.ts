import type { ComponentType } from "react";

import type { Role } from "./api/client";
import { AdminSettings } from "./pages/admin/AdminSettings";
import { AdminSlots } from "./pages/admin/AdminSlots";
import { AdminSubjects } from "./pages/admin/AdminSubjects";
import { AdminUsers } from "./pages/admin/AdminUsers";
import { FindLessons } from "./pages/student/FindLessons";
import { MyBookings } from "./pages/student/MyBookings";
import { TeacherSlots } from "./pages/teacher/TeacherSlots";
import { TeacherSubjects } from "./pages/teacher/TeacherSubjects";

export { ROLE_LABEL } from "./roles";

export interface NavItem {
  to: string;
  label: string;
  /** まだ作っていない画面は、省く（「これから作ります」と出す） */
  page?: ComponentType;
}

// 役割ごとの画面。中身は、画面ごとの PR で作る
export const NAV: Record<Role, NavItem[]> = {
  student: [
    { to: "/", label: "授業を探す", page: FindLessons },
    { to: "/bookings", label: "自分の予約", page: MyBookings },
  ],
  teacher: [
    { to: "/", label: "授業枠", page: TeacherSlots },
    { to: "/subjects", label: "担当科目", page: TeacherSubjects },
  ],
  admin: [
    { to: "/", label: "授業枠", page: AdminSlots },
    { to: "/users", label: "ユーザー", page: AdminUsers },
    { to: "/subjects", label: "科目", page: AdminSubjects },
    { to: "/settings", label: "設定", page: AdminSettings },
  ],
};
