# Prints the mortgage figures quoted in messages 6 and 7.
# Mortgage: 391,949 at 4.5 %, 2,013.45 a month, 350 months; month 1 = Oct 2026, so month 25 = Oct 2028.
# Usage: python3 .discord-loan-decisions/tools/calc.py
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
getcontext().prec=40
r=D('0.045')/12; P=D('391949'); inst=D('2013.45'); N=350
def pmt(bal,n): return bal*r/(1-(1+r)**(-n))
def q(x): return x.quantize(D('0.01'),ROUND_HALF_UP)
bal=P; interest=D(0)
for m in range(24):
    i=bal*r; interest+=i; bal=bal+i-inst
# Balance after 24 payments, i.e. just before the Oct 2028 change.
print('after 24:',q(bal),'interest so far',q(interest))
b24=bal
# Decision 6: 50,000 extra in Oct 2028. A recalculates the payment for the same end; B keeps the payment and ends early.
extra=D('50000'); b=b24-extra; left=N-24
A=pmt(b,left); print('A new inst',q(A))
iA=A*left-b
# B: keep the payment and count the months until repaid
bb=b; n=0; iB=D(0)
while bb>0:
    i=bb*r; iB+=i; bb=bb+i-inst; n+=1
print('B months',n,'months earlier',left-n,'last',q(inst+bb))
print('interest A',q(iA),'B',q(iB))
# Baseline: interest without the extra payment
bb=b24; i0=D(0)
for m in range(left): i=bb*r; i0+=i; bb=bb+i-inst
print('no extra interest',q(i0),'residual',q(bb))
# Decision 7, option A: a new payment from Oct 2028 with the end date kept; the last month pays whatever is left.
for new in (D('2500'),D('1800')):
    bb=b24; n=0; ii=D(0)
    while n<left:
        i=bb*r; ii+=i; n+=1
        if bb+i<=new or n==left:
            last=bb+i; bb=D(0); break
        bb=bb+i-new
    print(new,'months',n,'early',left-n,'last payment',q(last),'year month', 2026+ (9+24+n)//12, (9+24+n)%12+1,'interest',q(ii))
# plan start Oct 2026: month 1 = Oct 2026
def ym(k): # k-th installment, 1 = Oct 2026
    t=9+k-1; return 2026+t//12, t%12+1
print('end',ym(350),'month25',ym(25))
# Decision 7, option B: 1,800 a month with the end date moved until the loan is repaid
bb=b24;n=0
while bb>0 and n<2000:
    bb=bb+bb*r-D(1800); n+=1
print('1800 moved end months',n, ym(24+n))
