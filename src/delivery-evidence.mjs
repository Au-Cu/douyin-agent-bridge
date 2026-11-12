// A sender-side bubble is not evidence that the recipient received the text.
export function recipientEvidence(payload={}){
  const recipientVisibility=payload.recipientVisibility?.state||'unknown';
  return {recipientVisibility,recipientConfirmed:recipientVisibility!=='reported_invisible'&&(payload.deliveryReview?.resolution==='sent'||recipientVisibility==='confirmed')};
}
