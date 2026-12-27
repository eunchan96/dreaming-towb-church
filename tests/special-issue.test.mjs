import test from 'node:test';
import assert from 'node:assert/strict';
import {issueLabel,nextIssueNumber,previousBulletin} from '../lib/special-issue.ts';
import {shiftMarks,paintMarks,markedSegments,markedLines,dropMarkProps,lineRange,commonStyle} from '../lib/text-marks.ts';

const rows=[
 {serviceDate:'2026-12-20',issueNumber:51,items:['순서A','소식A']},
 {serviceDate:'2026-12-25',issueNumber:51,specialName:'성탄감사예배',items:['순서성탄','소식B']},
];
test('특별 주보는 이름을 보이고 호수를 쓰지 않는다', () => {
 assert.equal(issueLabel(51),'51호');assert.equal(issueLabel(51,' 성탄감사예배 '),'성탄감사예배');
 assert.equal(nextIssueNumber(rows),52);assert.equal(nextIssueNumber([]),1);
});
test('순서는 일반 주보에서, 소식은 가장 최근 주보에서 가져온다', () => {
 const found=previousBulletin(rows,'2026-12-27',item=>item.startsWith('소식'));
 assert.deepEqual(found.items,['순서A','소식B']);assert.equal(found.serviceDate,'2026-12-25');assert.equal(found.specialName,undefined);
 assert.equal(previousBulletin(rows,'2026-12-21',()=>false),rows[0]);
});
test('글자별 색·크기·굵기를 겹쳐 칠하고 글이 바뀌면 따라 움직인다', () => {
 const r={color:'r'};
 const marks=paintMarks(paintMarks([],0,5,r),2,3,{bold:true});
 assert.deepEqual(marks,[[0,2,r],[2,3,{color:'r',bold:true}],[3,5,r]]);
 assert.deepEqual(dropMarkProps(marks,['bold']),[[0,5,r]]);
 assert.deepEqual(commonStyle(marks,0,5),{color:'r'});assert.deepEqual(commonStyle(marks,2,3),{color:'r',bold:true});assert.deepEqual(commonStyle(marks,4,7),{});
 assert.deepEqual(shiftMarks([[2,4,r]],'가나다라마','XX가나다라마'),[[4,6,r]]);
 assert.deepEqual(shiftMarks([[0,2,r]],'가나다','가나X다'),[[0,2,r]]);
 assert.deepEqual(shiftMarks([[1,3,r]],'가나다라','가라'),[]);
 assert.deepEqual(markedSegments('가나다',[[1,2,r]]),[{text:'가'},{text:'나',style:r},{text:'다'}]);
});
test('정렬은 선택한 글자가 걸친 줄에 적용한다', () => {
 const text='하나\n둘셋\n넷';
 assert.deepEqual(lineRange(text,4,5),[3,6]);assert.deepEqual(lineRange(text,0,2),[0,3]);assert.deepEqual(lineRange(text,6,7),[6,7]);
 const lines=markedLines(text,paintMarks([],3,6,{align:'center'}));
 assert.deepEqual(lines.map(line=>line.align),[undefined,'center',undefined]);assert.equal(lines.map(line=>line.segments.map(part=>part.text).join('')).join(''),text);
});
