import {it,expect} from 'vitest'
import {hierarchy,choices,changeCatalog,changeDetails,matches,type Item} from './organization'

const tasks: Item[]=[
 {id:'a',todoistId:'123',name:'Project plan',details:{project:'Work',section:'Draft',labels:['quick']}},
 {id:'b',name:'Review',details:{parent_id:'123',project:'Home',section:'Draft'}},
 {id:'c',name:'Share',details:{parent_task_id:'b'}}
]
it('resolves imported and local subtasks and prevents cycles',()=>{
 const tree=hierarchy(tasks)
 expect(tree.parents.get('b')).toBe('a')
 expect(tree.children.get('b')).toEqual([tasks[2]])
 expect(tree.allowed('a','c')).toBe(false)
 expect(tree.allowed('b','b')).toBe(false)
 expect(tree.allowed('c','a')).toBe(true)
})
it('combines filters and includes unused sections in their own project',()=>{
 expect(matches(tasks[0],{project:'Work',label:'quick'})).toBe(true)
 expect(matches(tasks[0],{project:'Home',label:'quick'})).toBe(false)
 expect(choices(tasks,[{kind:'section',name:'Done',project:'Work'}],'Home').section).toEqual(['Draft'])
 expect(choices(tasks,[{kind:'section',name:'Done',project:'Work'}],'Work').section).toEqual(['Done','Draft'])
})
it('keeps section changes scoped and preserves imported identifiers on rename',()=>{
 const entry={kind:'section' as const,name:'Draft',project:'Home'}
 expect(changeDetails(tasks[0].details!,entry,'Later')).toEqual(tasks[0].details)
 expect(changeDetails({...tasks[1].details,section_id:'99'},entry,'Later')).toMatchObject({section_id:'99',section:'Later',parent_id:'123'})
 expect(changeCatalog([entry],{kind:'project',name:'Home'},'House')[0].project).toBe('House')
})
it('removes project assignments without removing other metadata',()=>{
 expect(changeDetails({project:'Work',project_id:'ABC',section_id:'DEF',section:'Draft',connector:true,labels:['a']},{kind:'project',name:'Work'},'')).toEqual({connector:true,labels:['a']})
})
