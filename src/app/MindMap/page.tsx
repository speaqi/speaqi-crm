import { redirect } from 'next/navigation'

// crm.speaqi.com/MindMap: l'indirizzo si scrive anche con le maiuscole.
// Non è un redirect in next.config perché lì le maiuscole non contano e /mindmap
// rimanderebbe a se stesso.
export default function MindMapAlias() {
  redirect('/mindmap')
}
