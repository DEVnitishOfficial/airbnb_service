package db

import (
	"AuthInGo/models"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/go-sql-driver/mysql"
)

// ErrEmailTaken means another account already uses the email (users.email is
// unique; the column's collation makes the check case-insensitive).
var ErrEmailTaken = errors.New("an account with this email already exists")

// MySQL's error number for a duplicate key
const mysqlDuplicateEntry = 1062

// Similir kind of implementation done in typescript for better understanding of go code.
/*
// The `User` model, analogous to your Go `models.User`
interface User {
    id: number;
    username: string;
    email: string;
    // ... other properties
}

// 1. The Interface (The Contract) - Exactly like Go
interface UserRepository {
    getById(id: string): Promise<User | null>;
    getByEmail(email: string): Promise<User | null>;
    create(username: string, email: string, hashedPassword: string): Promise<User>;
    getAll(): Promise<User[]>;
    deleteById(id: number): Promise<void>;
    updateById(id: number, user: User): Promise<User>;
}

// 2. The Class (Implementation) - The equivalent of your `UserRepositoryImpl` struct + methods
class UserRepositoryImpl implements UserRepository {
    // A private property for the database connection
    private db: any;

    // The constructor, equivalent to your `NewUserRepository` function
    constructor(db: any) {
        this.db = db;
    }

    // The method implementations, defined directly inside the class
    async getById(id: string): Promise<User | null> {
        // Your implementation logic here
        return null;
    }

    async getByEmail(email: string): Promise<User | null> {
        // Your implementation logic here
        return null;
    }

    // And so on for all other methods...
    async create(username: string, email: string, hashedPassword: string): Promise<User> {
      // Your implementation logic here
      return { id: 1, username, email } as User;
    }

    async getAll(): Promise<User[]> {
      // Your implementation logic here
      return [];
    }

    async deleteById(id: number): Promise<void> {
        // Your implementation logic here
    }

    async updateById(id: number, user: User): Promise<User> {
        // Your implementation logic here
        return user;
    }
}

// 3. Object Creation - The equivalent of calling your `NewUserRepository` function
const myDbConnection = {}; // Assume this is your database client
const userRepository: UserRepository = new UserRepositoryImpl(myDbConnection);
*/

// similir to typescript interface
type UserRepository interface {
	GetById(id string) (*models.User, error)
	GetByEmail(email string) (*models.User, error)
	Create(username string, email string, hashedPassword string) (*models.User, error)
	GetAll() ([]*models.User, error)
	DeleteById(id int64) error
	UpdateById(id int64, user *models.User) (*models.User, error)
	GetBulkUserInfoByIds(ids []int64) (map[int64]*models.User, error)
}

// similir to class in typescript, here in go it only take properties not consturctor and methods
type UserRepositoryImpl struct {
	db *sql.DB
}

// this is similir to the typescript consturctor, here it is not defined inside the struct rather it
// is attached to the struct using &UserRepositoryImpl
func NewUserRepository(_db *sql.DB) UserRepository {
	return &UserRepositoryImpl{
		db: _db,
	}
}

// this is similir to methods definiton in typescript which is written inside the class but here in
// golang it is attached to the class/struct using *UserRepositoryImpl
func (u *UserRepositoryImpl) GetAll() ([]*models.User, error) {

	query := "SELECT id, username, email, created_at, updated_at FROM users"
	rows, err := u.db.Query(query)

	if err != nil {
		slog.Error("Got error while fetching user", "err", err)
		return nil, err
	}

	defer rows.Close()

	var users []*models.User
	for rows.Next() {
		user := &models.User{}
		if err := rows.Scan(&user.ID, &user.Username, &user.Email, &user.CreatedAt, &user.UpdatedAt); err != nil {
			slog.Error("Got error while scanning user", "err", err)
			return nil, err
		}
		users = append(users, user)
	}

	if err := rows.Err(); err != nil {
		slog.Error("Error with rows", "err", err)
		return nil, err
	}

	return users, nil
}

func (u *UserRepositoryImpl) DeleteById(id int64) error {

	return nil
}

func (u *UserRepositoryImpl) UpdateById(id int64, user *models.User) (*models.User, error) {
	query := "UPDATE users SET username = ?, email = ?, password = ? WHERE id = ?"
	result, err := u.db.Exec(query, user.Username, user.Email, user.Password, id)

	if err != nil {
		slog.Error("Error updating user", "err", err)
		return nil, err
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		slog.Error("Error fetching rows affected", "err", err)
		return nil, err
	}
	if rowsAffected == 0 {
		slog.Debug("No user updated with the given ID")
		return nil, fmt.Errorf("no user updated")
	}

	updatedUser := &models.User{
		Username: user.Username,
		Email:    user.Email,
		Password: user.Password,
	}

	return updatedUser, nil
}

// Create inserts the user and gives them the default "user" role in one
// transaction. If any step fails nothing is kept, so a retry with the same
// email is not blocked by the unique index on a half-created account.
func (u *UserRepositoryImpl) Create(username string, email string, hashedPassword string) (user *models.User, err error) {
	tx, err := u.db.Begin()
	if err != nil {
		return nil, fmt.Errorf("begin signup transaction: %w", err)
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()

	result, err := tx.Exec("INSERT INTO users (username, email, password) VALUES (?, ?, ?)", username, email, hashedPassword)
	var mysqlErr *mysql.MySQLError
	if errors.As(err, &mysqlErr) && mysqlErr.Number == mysqlDuplicateEntry {
		return nil, ErrEmailTaken
	}
	if err != nil {
		return nil, fmt.Errorf("insert user: %w", err)
	}

	userID, err := result.LastInsertId()
	if err != nil {
		return nil, fmt.Errorf("read new user id: %w", err)
	}

	var roleID int64
	if err = tx.QueryRow("SELECT id FROM roles WHERE name = ?", "user").Scan(&roleID); err != nil {
		return nil, fmt.Errorf("load default role: %w", err)
	}
	if _, err = tx.Exec("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", userID, roleID); err != nil {
		return nil, fmt.Errorf("assign default role: %w", err)
	}
	if err = tx.Commit(); err != nil {
		return nil, fmt.Errorf("commit signup: %w", err)
	}

	return &models.User{ID: userID, Username: username, Email: email}, nil
}

func (u *UserRepositoryImpl) GetById(id string) (*models.User, error) {
	slog.Debug("Fetching user in UserRepository")

	// step 1 : Prepare the SQL query
	query := "SELECT id, username, email, created_at, updated_at FROM users WHERE id = ?"
	// step 2 : Execute the query
	row := u.db.QueryRow(query, id)
	// step 3 : Process the result
	// it simply creates a user object and scans the row into it
	user := &models.User{}

	// here row.Scan will scan the row into the user object
	err := row.Scan(&user.ID, &user.Username, &user.Email, &user.CreatedAt, &user.UpdatedAt)

	if err != nil {
		if err == sql.ErrNoRows {
			slog.Debug("No user found with the given ID")
			return nil, err
		} else {
			slog.Error("Error fetching user", "err", err)
			return nil, err
		}
	}
	// step 4 : Return the user
	return user, nil
}

func (u *UserRepositoryImpl) GetByEmail(email string) (*models.User, error) {

	query := "SELECT id, email, password from users where email = ?"

	row := u.db.QueryRow(query, email)

	user := &models.User{}

	err := row.Scan(&user.ID, &user.Email, &user.Password)

	if err != nil {
		if err == sql.ErrNoRows {
			slog.Debug("No user found with the given email")
			return nil, err
		} else {
			slog.Error("Error fetching user", "err", err)
			return nil, err
		}
	}
	return user, nil
}

// Get userInfo by ID in bulk for ReviewService
func (u *UserRepositoryImpl) GetBulkUserInfoByIds(ids []int64) (map[int64]*models.User, error) {
	slog.Debug("Fetching users in UserRepository by IDs", "value", ids)
	if len(ids) == 0 {
		return map[int64]*models.User{}, nil
	}
	// Create a query with the appropriate number of placeholders
	placeholders := make([]string, len(ids))
	args := make([]interface{}, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}
	query := fmt.Sprintf("SELECT id, username, email FROM users WHERE id IN (%s)", strings.Join(placeholders, ","))

	rows, err := u.db.Query(query, args...)
	if err != nil {
		slog.Error("Got error while fetching users by IDs", "err", err)
		return nil, err
	}
	defer rows.Close()

	userMap := make(map[int64]*models.User)
	for rows.Next() {
		user := &models.User{}
		if err := rows.Scan(&user.ID, &user.Username, &user.Email); err != nil {
			slog.Error("Error scanning user", "err", err)
			return nil, err
		}
		userMap[user.ID] = user
	}

	if err := rows.Err(); err != nil {
		slog.Error("Error with rows", "err", err)
		return nil, err
	}

	return userMap, nil
}
