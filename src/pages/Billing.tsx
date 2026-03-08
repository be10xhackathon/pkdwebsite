import { DashboardLayout } from "@/components/DashboardLayout";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const billItems = [
  { sl: 1, desc: "Room Charges", qty: "3 Days", rate: "₹3,500", amount: "₹10,500" },
  { sl: 2, desc: "ICU Charges", qty: "1 Day", rate: "₹6,000", amount: "₹6,000" },
  { sl: 3, desc: "Nursing Charges", qty: "4 Days", rate: "₹800", amount: "₹3,200" },
  { sl: 4, desc: "Doctor Visit Charges", qty: "4", rate: "₹500", amount: "₹2,000" },
  { sl: 5, desc: "Procedure Charges", qty: "1", rate: "₹15,000", amount: "₹15,000" },
  { sl: 6, desc: "Operation Theatre Charges", qty: "1", rate: "₹12,000", amount: "₹12,000" },
  { sl: 7, desc: "Medicines", qty: "—", rate: "—", amount: "₹7,850" },
  { sl: 8, desc: "Consumables", qty: "—", rate: "—", amount: "₹2,500" },
  { sl: 9, desc: "Laboratory Charges", qty: "—", rate: "—", amount: "₹3,750" },
  { sl: 10, desc: "Radiology Charges", qty: "—", rate: "—", amount: "₹2,200" },
  { sl: 11, desc: "Equipment Charges", qty: "—", rate: "—", amount: "₹1,500" },
  { sl: 12, desc: "Physiotherapy", qty: "—", rate: "—", amount: "₹1,000" },
];

const pharmaItems = [
  { sl: 1, name: "Paracetamol 650 mg", qty: 10, rate: "₹5", amount: "₹50" },
  { sl: 2, name: "Ceftriaxone Injection", qty: 4, rate: "₹120", amount: "₹480" },
  { sl: 3, name: "IV Fluids", qty: 3, rate: "₹90", amount: "₹270" },
];

const investigationItems = [
  { sl: 1, test: "Blood Test", amount: "₹900" },
  { sl: 2, test: "X-Ray", amount: "₹700" },
  { sl: 3, test: "ECG", amount: "₹600" },
];

const summaryItems = [
  { desc: "Total Hospital Charges", amount: "₹65,000" },
  { desc: "Discount", amount: "₹2,000" },
  { desc: "Net Amount", amount: "₹63,000" },
  { desc: "Advance Paid", amount: "₹10,000" },
  { desc: "Balance Payable", amount: "₹53,000" },
];

const Billing = () => (
  <DashboardLayout title="Billing" subtitle="Billing & Invoices">
    <div className="space-y-6">
      {/* Itemized Bill Details */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">4️⃣ Itemized Bill Details</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">Sl No</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {billItems.map((item) => (
                <TableRow key={item.sl}>
                  <TableCell>{item.sl}</TableCell>
                  <TableCell>{item.desc}</TableCell>
                  <TableCell>{item.qty}</TableCell>
                  <TableCell className="text-right">{item.rate}</TableCell>
                  <TableCell className="text-right">{item.amount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Pharmacy Details */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">5️⃣ Pharmacy Details</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">Sl No</TableHead>
                <TableHead>Medicine Name</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pharmaItems.map((item) => (
                <TableRow key={item.sl}>
                  <TableCell>{item.sl}</TableCell>
                  <TableCell>{item.name}</TableCell>
                  <TableCell>{item.qty}</TableCell>
                  <TableCell className="text-right">{item.rate}</TableCell>
                  <TableCell className="text-right">{item.amount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Investigation Details */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">6️⃣ Investigation Details</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">Sl No</TableHead>
                <TableHead>Test Name</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {investigationItems.map((item) => (
                <TableRow key={item.sl}>
                  <TableCell>{item.sl}</TableCell>
                  <TableCell>{item.test}</TableCell>
                  <TableCell className="text-right">{item.amount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Bill Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">7️⃣ Bill Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summaryItems.slice(0, -1).map((item) => (
                <TableRow key={item.desc}>
                  <TableCell>{item.desc}</TableCell>
                  <TableCell className="text-right">{item.amount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-bold">Balance Payable</TableCell>
                <TableCell className="text-right font-bold">₹53,000</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>
    </div>
  </DashboardLayout>
);

export default Billing;
