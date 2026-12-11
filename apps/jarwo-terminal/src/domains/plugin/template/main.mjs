// Kode plugin ini jalan di PC sendiri (Node.js), terpisah dari jendela Jarwo.
export default function activate(orca) {
  let working = 0
  const busy = new Set()

  orca.commands.register('hello', async () => {
    await orca.host.call('notifications.show', { title: 'Plugin berjalan', body: `Agen yang sedang bekerja: ${working}` })
  })

  orca.events.on('agent.status.changed', async ({ paneKey, state }) => {
    if (state === 'working') busy.add(paneKey)
    else busy.delete(paneKey)
    working = busy.size
    await orca.host.call('statusBar.update', { id: 'main', text: working ? `${working} agen bekerja` : 'Agen diam' })
  })

  orca.log('plugin dinyalakan')
}
