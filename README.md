# 🚌 Shuttle Bus Management System

A web-based shuttle bus management system developed to manage vehicle routes, schedules, employee assignments, and transportation operations.

## 📌 About The Project

The Shuttle Bus Management System is a web application designed to simplify and improve shuttle bus operations. The system allows administrators to manage employee information, vehicle routes, vehicle schedules, and job assignments through a centralized platform.

This project was developed as part of an academic Mini Project to practice web application development, database design, and system integration.

## ✨ Features

- **Employee Management** – Manage employee information, departments, and positions.
- **User Authentication** – Login system for authorized users.
- **Role & Permission Management** – Control access to system functions based on user positions.
- **Vehicle Route Management** – Manage shuttle bus routes and transportation information.
- **Vehicle Schedule Management** – Manage vehicle rounds and schedules.
- **Job Assignment** – Assign employees and vehicles to transportation tasks.
- **Dashboard & Reports** – Display transportation data and operational reports.

## 🛠️ Technologies Used

| Technology | Description |
|---|---|
| Node.js | Backend development |
| JavaScript | Application programming |
| Oracle Database | Database management |
| SQL | Database design and queries |
| HTML | Web page structure |
| CSS | Web page styling |

## 🗄️ Database

The system uses Oracle Database to store and manage information.

Main database tables include:

- `employees` – Employee information
- `departments` – Department information
- `positions` – Employee positions
- `screens` – System menu and screen information
- `position_permissions` – User access permissions

Additional tables support vehicle routes, schedules, and job assignments.

## 📂 Project Structure

```text
Shuttle-Bus-Management-System/
│
├── client/
│   ├── public/
│   └── src/
│
├── server/
│   ├── db.js
│   ├── routes/
│   └── ...
│
├── README.md
└── package.json
```

*Note: The structure above is a general project overview. Adjust folder names to match the actual repository.*

## ⚙️ Installation & Setup

### 1. Clone the repository

```bash
git clone YOUR_REPOSITORY_URL
```

### 2. Install dependencies

Navigate to the server directory:

```bash
cd server
npm install
```

### 3. Configure environment variables

Create a `.env` file in the server directory:

```env
DB_USER=your_database_username
DB_PASSWORD=your_database_password
DB_HOST=localhost
DB_PORT=1521
DB_SERVICE=your_database_service
```

### 4. Set up the database

- Open Oracle SQL Developer.
- Connect to your Oracle Database.
- Execute the provided SQL scripts to create the required tables.

### 5. Run the application

```bash
npm start
```

*Run the client application separately if the project uses a separate frontend.*

## 🎯 Project Objectives

- Develop a web-based shuttle bus management system.
- Practice backend and frontend development.
- Design and manage relational databases using Oracle SQL.
- Improve understanding of authentication and user permissions.
- Apply programming skills to solve real-world transportation management problems.
