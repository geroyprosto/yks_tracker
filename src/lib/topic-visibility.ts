export function isExcludedTytSubject(subject: string) {
  const name = subject.trim().toLocaleLowerCase('tr');
  return name === 'felsefe' || name === 'tarih' || name === 'din' || name.startsWith('din kültürü');
}
