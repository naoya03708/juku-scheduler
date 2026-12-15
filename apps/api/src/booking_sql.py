"""予約の整合性を守る SQL。スロットと予約の両方から使うので、ここに集める。

値は ? で束縛し、文は固定にする。
"""

# 空いている席の数だけ、キャンセル待ちを古い順に繰り上げる（引数：slot_id を 3 回）。
# 席が空いたとき（キャンセル、定員の増加）に呼ぶ。何回呼んでも、定員を超えて繰り上がらない
PROMOTE = (
    "UPDATE bookings SET status = 'booked' WHERE id IN ("
    "  SELECT id FROM bookings WHERE slot_id = ? AND status = 'waitlisted' ORDER BY id "
    "  LIMIT MAX(0, (SELECT capacity FROM slots WHERE id = ?) "
    "                - (SELECT COUNT(*) FROM bookings WHERE slot_id = ? AND status = 'booked')))"
)

# 授業の中止に合わせて、その枠の有効な予約を全部取り消す（引数：cancelled_at、slot_id）
CANCEL_ALL_FOR_SLOT = (
    "UPDATE bookings SET status = 'cancelled', cancelled_at = ? "
    "WHERE slot_id = ? AND status != 'cancelled'"
)
