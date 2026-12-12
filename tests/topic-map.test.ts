import assert from 'node:assert/strict';
import test from 'node:test';
import type {Topic} from '../src/lib/domain/types';
import {matchesSearchTerms, normalizeSearchText, searchTerms} from '../src/lib/search-text';
import {filterTopicMap, indexTopicMap, topicParentOptions} from '../src/lib/topic-map';

const sample: Topic = {
  id: 'light', exam: 'TYT', subject: 'Fizik', name: 'Işığın Kırılması',
  parent_id: null, mastery: 4, notes: 'sadece özel not', review_requested: true,
  source: '', next_step: 'Testi kontrol et', revision: 2, updated_at: '2026-12-01T12:00:00Z',
};
const index = indexTopicMap([
  {...sample, id: 'other', exam: 'AYT', review_requested: false},
  sample,
  {...sample, id: 'sound', name: 'Ses', review_requested: false, mastery: 0},
  {...sample, id: 'excluded', subject: 'Din Kültürü ve Ahlak Bilgisi', name: 'Bilgi'},
  {...sample, id: 'history', exam: 'AYT', subject: 'Tarih', name: 'Çağlar', mastery: 2},
]);
const all = {query: '', exam: 'all', level: 'all', reviewOnly: false};

test('Turkish search accepts ASCII, dotted and dotless I, accents and reordered terms', () => {
  const text = normalizeSearchText('TYT Fizik · Işığın Kırılması');
  for (const query of [' ISIGIN  fizİk ', 'kirilmasi\ttyt  isig', 'KIRILMASI ışığın', 'IS\u0327IG\u0306IN']) {
    assert.equal(matchesSearchTerms(text, searchTerms(query)), true, query);
  }
  assert.equal(matchesSearchTerms(text, searchTerms('ışık AYT')), false);
  assert.equal(normalizeSearchText('İçbükey   ÖLÇÜM, hâkim'), 'icbukey olcum, hakim');
  assert.deepEqual(searchTerms('  \t\n '), []);
});

test('only visible names, subjects and exam labels participate in topic lookup', () => {
  const result = filterTopicMap(index, {...all, query: '  '});
  assert.equal(result.active, false);
  assert.equal(result.count, 4);
  assert.equal(result.reviewCount, 2);
  assert.deepEqual(result.groups.map(group => group.key), ['TYT|Fizik', 'AYT|Fizik', 'AYT|Tarih']);
  for (const query of ['özel not', 'kontrol', 'din kültürü']) {
    assert.equal(filterTopicMap(index, {...all, query}).count, 0);
  }
  assert.equal(filterTopicMap(index, {...all, query: 'tarih AYT caglar'}).count, 1);
});

test('exam, mastery and review filters intersect without changing subject or overall progress', () => {
  const filters = {...all, query: 'fizik', level: '4', reviewOnly: true};
  const result = filterTopicMap(index, filters);
  assert.equal(result.active, true);
  assert.equal(result.reviewCount, 1);
  assert.deepEqual(result.groups.map(g => [g.total, g.completed, g.topics.map(t => t.id)]), [[2, 1, ['light']]]);
  assert.equal(filterTopicMap(index, {...filters, exam: 'AYT'}).count, 0);
  assert.equal(filterTopicMap(index, {...all, level: '0'}).count, 1);
  assert.equal(filterTopicMap(index, {...all, reviewOnly: true}).count, 2);
  assert.equal(index.completedTopics, 2);
  assert.equal(index.reviewTotal, 2);
  assert.equal(index.visibleTopics.length, 4);
});

test('a topic selected through site search targets its ID even with identical names', () => {
  const result = filterTopicMap(index, {...all, topicId: 'other'});
  assert.equal(result.active, true);
  assert.equal(result.count, 1);
  assert.equal(result.groups[0].topics[0].id, 'other');
  assert.equal(filterTopicMap(index, {...all, topicId: 'excluded'}).count, 0);
  assert.equal(filterTopicMap(indexTopicMap([]), all).count, 0);
});

test('parent options must match the selected exam and trimmed subject and cannot create a cycle', () => {
  const topics: Topic[] = [
    sample, {...sample, id: 'other-exam', exam: 'AYT'}, {...sample, id: 'other-subject', subject: 'Kimya'},
    {...sample, id: 'peer'}, {...sample, id: 'child', parent_id: sample.id},
    {...sample, id: 'grandchild', parent_id: 'child'},
  ];
  assert.deepEqual(topicParentOptions(topics, 'TYT', ' Fizik ', sample.id).map(t => t.id), ['peer']);
  assert.deepEqual(topicParentOptions(topics, 'AYT', 'Fizik').map(t => t.id), ['other-exam']);
  assert.equal(topicParentOptions(topics, 'TYT', 'Fizik').length, 4);
  assert.equal(topicParentOptions(topics, 'TYT', '').length, 0);
});
