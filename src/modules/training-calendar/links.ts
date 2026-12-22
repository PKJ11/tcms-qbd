// In-app link to a unit's Training Calendar for a year
export const calendarLink = (unitCode: string, year: number) =>
  `/reports?open=training-calendar&unit=${encodeURIComponent(unitCode)}&year=${year}`
