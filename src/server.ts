import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

app.get('/', (req: Request, res: Response) => {
    res.send("server is running");
});

app.listen(5000, () => {
    console.log("server is running on port 5000");
})