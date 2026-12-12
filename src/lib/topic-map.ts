import type {Topic} from './domain/types';
import {matchesSearchTerms, normalizeSearchText, searchTerms} from './search-text';
import {isExcludedTytSubject} from './topic-visibility';

type TopicGroup = {
  key: string;
  exam: Topic['exam'];
  subject: string;
  completed: number;
  rows: {topic: Topic; searchText: string}[];
};

/** Build subject totals and search keys once, independently of the active filters. */
export function indexTopicMap(topics: Topic[]) {
  const visibleTopics = topics.filter(t => t.exam !== 'TYT' || !isExcludedTytSubject(t.subject));
  const bySubject = new Map<string, TopicGroup>();
  let completedTopics = 0;
  let reviewTotal = 0;
  for (const topic of visibleTopics) {
    const {exam, subject, name} = topic;
    const key = exam + '|' + subject;
    let group = bySubject.get(key);
    if (!group) {
      group = {key, exam, subject, completed: 0, rows: []};
      bySubject.set(key, group);
    }
    if (topic.mastery === 4) {
      completedTopics++;
      group.completed++;
    }
    if (topic.review_requested) reviewTotal++;
    group.rows.push({topic, searchText: normalizeSearchText([exam, subject, name].join(' '))});
  }
  const groups = [...bySubject.values()].sort((a, b) =>
    a.exam === b.exam ? a.subject.localeCompare(b.subject, 'tr') : a.exam === 'TYT' ? -1 : 1);
  return {visibleTopics, groups, completedTopics, reviewTotal};
}

type TopicFilters = {
  query: string;
  exam: string;
  level: string;
  reviewOnly: boolean;
  topicId?: string;
};

export function filterTopicMap(index: ReturnType<typeof indexTopicMap>, filters: TopicFilters) {
  const {exam, level, reviewOnly, topicId} = filters;
  const terms = searchTerms(filters.query);
  const active = Boolean(topicId || terms.length || exam !== 'all' || level !== 'all' || reviewOnly);
  let count = 0;
  let reviewCount = 0;
  const groups = index.groups.flatMap(({rows, ...group}) => {
    if (exam !== 'all' && exam !== group.exam) return [];
    const topics: Topic[] = [];
    for (const {topic, searchText} of rows) {
      if (topicId && topic.id !== topicId) continue;
      if (level !== 'all' && topic.mastery !== Number(level)) continue;
      if (!matchesSearchTerms(searchText, terms)) continue;
      if (topic.review_requested) reviewCount++;
      else if (reviewOnly) continue;
      topics.push(topic);
    }
    count += topics.length;
    return topics.length ? [{...group, total: rows.length, topics}] : [];
  });
  return {groups, count, reviewCount, active};
}

/** Mirror the same-exam, same-subject and no-cycle rules of topic.update. */
export function topicParentOptions(topics: Topic[], exam: string, subject: string, editingId?: string) {
  const excluded = new Set<string>();
  if (editingId) {
    const children = new Map<string, string[]>();
    for (const {id, parent_id} of topics) {
      if (!parent_id) continue;
      const siblings = children.get(parent_id) ?? [];
      siblings.push(id);
      children.set(parent_id, siblings);
    }
    const pending = [editingId];
    while (pending.length) {
      const id = pending.pop()!;
      if (excluded.has(id)) continue;
      excluded.add(id);
      pending.push(...(children.get(id) ?? []));
    }
  }
  const trimmed = subject.trim();
  return topics.filter(t => t.exam === exam && t.subject === trimmed && !excluded.has(t.id));
}
