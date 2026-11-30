-- Rename "Topic Groups" to "Default Topics". Tables, column, keys and indexes
-- are renamed in place — no data is copied or lost.
ALTER TABLE "topic_groups" RENAME TO "default_topic_lists";
ALTER TABLE "topic_group_items" RENAME TO "default_topic_items";
ALTER TABLE "default_topic_items" RENAME COLUMN "groupId" TO "listId";

ALTER TABLE "default_topic_lists" RENAME CONSTRAINT "topic_groups_pkey" TO "default_topic_lists_pkey";
ALTER TABLE "default_topic_lists" RENAME CONSTRAINT "topic_groups_departmentId_fkey" TO "default_topic_lists_departmentId_fkey";
ALTER TABLE "default_topic_lists" RENAME CONSTRAINT "topic_groups_unitId_fkey" TO "default_topic_lists_unitId_fkey";
ALTER TABLE "default_topic_lists" RENAME CONSTRAINT "topic_groups_sectionId_fkey" TO "default_topic_lists_sectionId_fkey";
ALTER TABLE "default_topic_lists" RENAME CONSTRAINT "topic_groups_createdById_fkey" TO "default_topic_lists_createdById_fkey";

ALTER TABLE "default_topic_items" RENAME CONSTRAINT "topic_group_items_pkey" TO "default_topic_items_pkey";
ALTER TABLE "default_topic_items" RENAME CONSTRAINT "topic_group_items_groupId_fkey" TO "default_topic_items_listId_fkey";
ALTER TABLE "default_topic_items" RENAME CONSTRAINT "topic_group_items_topicId_fkey" TO "default_topic_items_topicId_fkey";
ALTER INDEX "topic_group_items_groupId_topicId_key" RENAME TO "default_topic_items_listId_topicId_key";
