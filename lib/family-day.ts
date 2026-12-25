/** 一次统计只创建一个时区转换器，按家庭所在地的日历日归组。 */
export function familyDay(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return (seconds: number) => formatter.format(seconds * 1000)
}
