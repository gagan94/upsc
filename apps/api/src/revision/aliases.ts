import { alias } from 'drizzle-orm/pg-core';
import { syllabusNodes } from '../db/schema';

export const subjectNodeAlias = alias(syllabusNodes, 'subject_node');
export const topicNodeAlias = alias(syllabusNodes, 'topic_node');
