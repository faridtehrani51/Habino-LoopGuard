export interface DocumentNoteMentionUser {
  id: string;
  fullName: string;
}

export function getDocumentNoteMentionIds(
  content: string,
  knownUsers: readonly DocumentNoteMentionUser[]
): string[] {
  const mentionedIds = new Set<string>();

  for (const user of knownUsers) {
    if (!user.fullName) continue;

    const escapedName = user.fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mentionPattern = new RegExp(
      `(^|[\\s([{])@${escapedName}(?=$|[\\s.,!?؛،:)\\]}])`,
      'u'
    );

    if (mentionPattern.test(content)) mentionedIds.add(user.id);
  }

  return [...mentionedIds];
}
