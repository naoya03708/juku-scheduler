import { useUser } from "../../auth";
import { SlotBoard } from "../slots/SlotBoard";

/** 先生：自分の授業枠（週ごと）と、予約した生徒 */
export function TeacherSlots() {
  const user = useUser();
  return <SlotBoard teachers={[{ id: user.id, name: user.name }]} teacherFilter={user.id} />;
}
