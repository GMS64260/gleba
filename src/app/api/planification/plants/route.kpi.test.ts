import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
const m=vi.hoisted(()=>({ besoins:vi.fn() }))
vi.mock('@/lib/auth-utils',()=>({ requireAuthApi:async()=>({error:null,session:{user:{id:'u1'}}}),getUserId:(s:{user:{id:string}})=>s.user.id }))
vi.mock('@/lib/planification',()=>({getBesoinsPlants:m.besoins}))
vi.mock('@/lib/prisma',()=>({default:{espece:{findMany:async()=>[{id:'poireau',nom:'Poireau'}]},variete:{findMany:async()=>[{id:'v1',nom:'Variété 1'},{id:'v2',nom:'Variété 2'}]}}}))
import { GET } from './route'
beforeEach(()=>vi.clearAllMocks())
it('les cartes comptent les espèces distinctes malgré les successions et les variétés',async()=>{
  m.besoins.mockResolvedValue([
    { especeId:'poireau',varieteId:'v1',semainePlantation:20,nbPlants:100,stockActuel:0,aCommander:110,cultures:[{plancheId:'A1',surface:10,nbPlants:100}] },
    { especeId:'poireau',varieteId:'v2',semainePlantation:22,nbPlants:50,stockActuel:0,aCommander:55,cultures:[{plancheId:'A2',surface:5,nbPlants:50}] },
  ])
  const res=await GET(new NextRequest('http://localhost/api/planification/plants?annee=2026'))
  const {stats}=await res.json()
  expect(res.status).toBe(200)
  expect(stats).toMatchObject({nbEspeces:1,especesSansStock:1,totalPlants:150,totalCultures:2,totalACommander:165,parSemaine:{20:100,22:50}})
})
// Fiche du 2026-12-31 : 90 plants pour 145 à produire, et la carte annonçait « 1 espèce sans stock ».
it('une espèce en partie couverte est « à compléter », pas « sans stock » ; les quantités ne changent pas',async()=>{
  m.besoins.mockResolvedValue([
    { especeId:'tomate',varieteId:'v1',semainePlantation:11,nbPlants:50,stockActuel:55,aCommander:0,cultures:[{plancheId:'serre-a',surface:10,nbPlants:50}] },
    { especeId:'tomate',varieteId:'v1',semainePlantation:14,nbPlants:50,stockActuel:15,aCommander:40,cultures:[{plancheId:'serre-b',surface:10,nbPlants:50}] },
    { especeId:'tomate',varieteId:'v2',semainePlantation:19,nbPlants:31,stockActuel:20,aCommander:15,cultures:[{plancheId:'serre-a',surface:6,nbPlants:31}] },
    // Le stock d'une espèce se lit sur toutes ses lignes : la première semaine a pu tout prendre.
    { especeId:'poireau',varieteId:null,semainePlantation:20,nbPlants:40,stockActuel:44,aCommander:0,cultures:[{plancheId:'A1',surface:4,nbPlants:40}] },
    { especeId:'poireau',varieteId:null,semainePlantation:24,nbPlants:40,stockActuel:0,aCommander:44,cultures:[{plancheId:'A2',surface:4,nbPlants:40}] },
    { especeId:'chou',varieteId:null,semainePlantation:30,nbPlants:10,stockActuel:0,aCommander:11,cultures:[{plancheId:'B1',surface:2,nbPlants:10}] },
    { especeId:'salade',varieteId:null,semainePlantation:12,nbPlants:10,stockActuel:11,aCommander:0,cultures:[{plancheId:'B2',surface:2,nbPlants:10}] },
  ])
  const {stats}=await (await GET(new NextRequest('http://localhost/api/planification/plants?annee=2027'))).json()
  expect(stats).toMatchObject({nbEspeces:4,especesSansStock:1,especesACompleter:2,totalACommander:110})
})

